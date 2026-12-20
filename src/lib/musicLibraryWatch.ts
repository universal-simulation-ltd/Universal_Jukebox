// Refresh the Music library by itself when the iPhone's changes (James,
// 2026-12-20: "Yes please", to Jukebox refreshing its list whenever the
// iPhone's Music library changes). An album synced again from the Mac, or
// downloaded again, comes back with new persistent IDs, and the songs Jukebox
// still listed under the old ones failed to play ("All my Bob Dylan tracks
// aren't loading") until Tune ▸ Refresh was tapped.
//
// ⚠️ HOW IT KNOWS: iOS keeps the date the Music library last changed
// (`MPMediaLibrary.lastModifiedDate`). Newer than when Jukebox last read the
// library (its root's `scannedAt`) means read it again. Checked once the saved
// library is up, and each time Jukebox comes back on screen, which is when a
// change made in the Music app or by a sync can have happened.
//
// ⚠️ QUIETLY: no scan card, no message, only new albums' sleeves fetched
// (`importMusicLibrary({ quiet: true })`). The shelves change only once the
// new list is complete.

import { musicLibraryModifiedAt } from './appleMusic'
import { useLibraryStore } from '../stores/libraryStore'

let running = false
let started = false

/** Read the Music library again if it changed since Jukebox last read it. */
export async function refreshIfMusicLibraryChanged(): Promise<boolean> {
  if (running) return false
  const root = useLibraryStore.getState().roots.find((r) => r.source === 'music-library')
  if (!root) return false
  running = true
  try {
    const at = await musicLibraryModifiedAt()
    if (at == null || at <= (root.scannedAt ?? 0)) return false
    await useLibraryStore.getState().importMusicLibrary({ quiet: true })
    return true
  } catch (err) {
    console.error('[jukebox] Could not check the Music library for changes:', err)
    return false
  } finally {
    running = false
  }
}

/** Start watching: once now (after the saved library is up), then on every return to the screen. */
export function watchMusicLibrary(): void {
  if (started || typeof document === 'undefined') return
  started = true
  void useLibraryStore
    .getState()
    .hydrate()
    .then(() => refreshIfMusicLibraryChanged())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshIfMusicLibraryChanged()
  })
}
