import { useEffect } from 'react'
import { currentRoute, goHome } from './route'
import { currentTrack, usePlayerStore } from '../stores/playerStore'

// ⚠️ THE APP NEVER OPENS ON AN EMPTY PLAYER (James, 2027-01-01: "Sometimes I
// open it and it says no album playing, choose one. I don't know why it
// doesn't just go straight to the main app so you can choose between artist,
// album, podcast, etc.").
//
// A reload keeps the address: the phone's WebView, thrown away in the
// background and loaded again, comes back on `#/playing`, and so does a browser
// tab or the desktop window. The queue does not come back with it, so the
// first screen was "Nothing playing." with one link on it. Opened on Now
// Playing or Up next with nothing on, the app goes to the front door instead
// (`goHome`: the starred tab, with the tab bar under it).
//
// ⚠️ ONCE, AT LAUNCH, and not whenever the player is empty: `playTracks` and
// `resume` open Now Playing a line BEFORE they fill the queue, and a song
// Siri started is adopted from the engine a moment after the page loads.
//
// ⚠️ CALL IT AFTER THE SHELL'S `useRoute`. `goHome` announces the move with
// `NAVIGATED`, and effects run in order: called first, the announcement would
// land before `useRoute` was listening and the screen would stay where it was.
export function useLeaveEmptyStageAtLaunch(): void {
  useEffect(() => {
    const { view } = currentRoute()
    if (view !== 'playing' && view !== 'queue') return
    if (currentTrack(usePlayerStore.getState())) return
    goHome()
  }, [])
}
