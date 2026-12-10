// Select several, then act (the suite rule for every list; @unisim/sdk's
// useSelection, SelectCheckbox and SelectionBar, since 0.227.0) — the
// website's library and shelves.
//
// ⚠️ TICK BOXES ON THE WEBSITE ONLY. The phone screens share TrackList,
// AlbumGrid and the Jukebox tab, and a row of tick boxes over a phone's record
// shelves is not that app. So every shared list asks `selectSeveral()` before
// it draws a tick box. The phone's own lists (`native/`) select on a hold
// instead (BRANDING.md, "Press and hold selects"): a song row's hold ticks it,
// an album's or artist's hold sheet has Select, and the same `RemoveBar` then
// comes in over the list.
//
// ⚠️ AND THE CONFIRM IS OURS, NOT THE BAR'S. The SDK asks "Delete 3 songs? This
// cannot be undone." Here nothing is deleted and everything can be undone. The
// bar's button says Remove selected wherever rows only leave a list
// (`action="remove"`, SDK 0.228.0; `components/RemoveBar`), and Delete selected
// only for shelves, which really go. Remove selected in the library is Remove from Jukebox (`lib/hidden.ts`; the
// files stay put and Tune this app ▸ Your library puts them back), on the
// Jukebox tab it deletes the shelves and never their songs, and in Fine-tune it
// takes songs off one shelf. So each list passes `confirm` with words that say
// which.

import { phoneConfirm } from '@unisim/sdk'
import { create } from 'zustand'
import { phoneScreens } from '../native/shell'
import { removeFromJukebox } from './removeFromJukebox'
import type { HiddenKind } from './hidden'
import type { Track } from './types'

/** Whether this screen can show the tick boxes — the website and the desktop app, never the phone screens. */
export function selectSeveral(): boolean {
  return !phoneScreens()
}

// ⚠️ THE TICK BOXES SHOW ONLY WHILE THE LIST OPTIONS ARE OPEN (James,
// 2026-12-10: "I don't like the select boxes on desktop, can we only show them
// when the list options button is active"). The icon after the tabs (`App.tsx`)
// opens and closes them, and this is where its state lives, so the album and
// artist pages opened from a list follow it too. Closed, a list has nothing to
// select and its selection goes; in the Songs list the album cover sits where
// the box was (`TrackList` `SongRow`). The Jukebox tab has no list options, so
// its shelves keep their boxes (`JukeboxShelves`).
const useListOptions = create<{ open: boolean }>(() => ({ open: false }))

/** Whether the list options are open: the icon after the tabs. */
export function useListOptionsOpen(): boolean {
  return useListOptions((s) => s.open)
}

export function setListOptionsOpen(open: boolean | ((was: boolean) => boolean)): void {
  useListOptions.setState((s) => ({ open: typeof open === 'function' ? open(s.open) : open }))
}

/** Whether a list draws its tick boxes now: this screen can, and the list options are open. */
export function useTicking(): boolean {
  const open = useListOptionsOpen()
  return selectSeveral() && open
}

/** Ask before Delete / Remove selected, in the list's own words. A removal can be undone, so its button is not red. */
export function askFirst(question: string, explain: string | undefined, confirmLabel: string, danger = true): Promise<boolean> {
  return phoneConfirm({ message: explain ? `${question}\n\n${explain}` : question, confirmLabel, danger })
}

/**
 * Several removed from Jukebox at once, each through the one way in that the
 * long-press sheet's "Remove from Jukebox" uses, so each also leaves Up next.
 */
export function removeManyFromJukebox(kind: HiddenKind, keys: readonly string[]): void {
  for (const key of keys) removeFromJukebox(kind, key)
}

/**
 * Ticked songs of a page's list (an album, an artist's songs) removed from
 * Jukebox — by PATH, the key a song is removed by (`lib/hidden.ts`). `emptied`
 * runs when that was every song on the page, which then has nothing to show.
 */
export function removeSongsFromJukebox(songs: readonly Track[], ids: readonly string[], emptied?: () => void): void {
  const chosen = new Set(ids)
  removeManyFromJukebox('tracks', songs.filter((track) => chosen.has(track.id)).map((track) => track.path))
  if (emptied && songs.every((track) => chosen.has(track.id))) emptied()
}
