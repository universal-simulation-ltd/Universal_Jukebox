// Which tracks have a lyrics file KEPT for them with words in it: an `.lrc`
// found beside the song (`folderLyrics.ts`), one the person added, or one
// looked up on lrclib. The other half of "has lyrics" — the song's own tags —
// is `Track.hasLyrics`; `trackLyrics` asks both, for the lyric-sheet mark
// on the lists (James, 2026-10-20: "an icon on each album / track to show if
// there's lyrics available").
//
// ⚠️ A set read from IndexedDB, not a flag copied onto the track: these files
// come and go on their own (a rescan drops a `.lrc` that has gone, Settings
// forgets the downloaded ones), and a copy would go stale. Read again whenever
// `library.ts` says one changed.

import { create } from 'zustand'
import { lyricRecordIds, onLyricRecordsChanged, type KeptLyrics } from './library'
import type { LyricsKind, Track } from './types'

export const useLyricRecords = create<{ ids: ReadonlyMap<string, KeptLyrics> }>(() => ({ ids: new Map() }))

let reading = false
let again = false
async function read(): Promise<void> {
  if (reading) {
    again = true
    return
  }
  reading = true
  try {
    do {
      again = false
      const ids = await lyricRecordIds().catch(() => null)
      if (ids) useLyricRecords.setState({ ids })
    } while (again)
  } finally {
    reading = false
  }
}

if (typeof indexedDB !== 'undefined') {
  void read()
  onLyricRecordsChanged(() => void read())
}

/**
 * What words a track has to hand, for the lyric marks: timed, plain, or null
 * for none. Mirrors the order the player looks (`localLyricSheet`): the
 * person's own file first, then the song's tags, then one looked up.
 */
export function trackLyrics(track: Track, kept: ReadonlyMap<string, KeptLyrics>): LyricsKind | null {
  const record = kept.get(track.id)
  if (record?.own) return record.timed ? 'timed' : 'plain'
  if (track.hasLyrics === true) return track.lyricsTimed ? 'timed' : 'plain'
  if (record) return record.timed ? 'timed' : 'plain'
  return null
}
