// A playlist's side effects: reading the picked or dropped file, putting it on
// a shelf, and saving a shelf as a file. What a playlist IS, and how its songs
// are found, is `playlists.ts`.

import { create } from 'zustand'
import { isMusicLibraryTrack } from './appleMusic'
import { buildM3u, decodePlaylist, matchPlaylist, parseM3u, playlistFileName, shelfForPlaylist } from './playlists'
import { prefixOf, rootOf } from './roots'
import { saveTextFile } from './saveText'
import { NAME_MAX, NEW_SHELF } from './shelves'
import type { Track } from './types'
import { useLibraryStore } from '../stores/libraryStore'
import { useShelvesStore } from '../stores/shelvesStore'
import { getT } from '../i18n/runtime.ts'

/** A list of ten thousand songs is about a megabyte; past this it is some other file. */
const MAX_BYTES = 8 * 1024 * 1024

export interface PlaylistNotice {
  text: string
  /** The songs this library hasn't got, as the list names them. */
  missing: string[]
}

/** What the last import did, shown on the shelves' page until it is closed. */
export const usePlaylistNotice = create<{ notice: PlaylistNotice | null }>(() => ({ notice: null }))

const say = (text: string, missing: string[] = []) => usePlaylistNotice.setState({ notice: { text, missing } })

export function importPlaylistText(text: string, fileName: string): void {
  const t = getT()
  const playlist = parseM3u(text, fileName)
  if (!playlist) return say(t('shelves.playlist_invalid', { file: fileName }))
  const { tracks } = useLibraryStore.getState()
  const found = matchPlaylist(playlist.entries, tracks)
  const ids = [...new Set(found.filter((s): s is Track => s !== null).map((s) => s.id))]
  const missing = playlist.entries.filter((_, i) => !found[i]).map((e) => e.label ?? e.path.replace(/^.*[\\/]/, ''))
  const name = playlist.name.slice(0, NAME_MAX).trim()
  if (ids.length === 0) return say(t('shelves.playlist_none_found', { name }), tracks.length > 0 ? missing : [])
  const store = useShelvesStore.getState()
  const here = shelfForPlaylist(store.shelves, name, ids)
  const added = ids.filter((id) => !here?.trackIds.includes(id)).length
  if (added > 0) {
    const shelfId = store.add(here?.id ?? NEW_SHELF, ids)
    if (!here && name) useShelvesStore.getState().rename(shelfId, name)
  }
  say(added > 0 ? t.plural('shelves.playlist_added', added, { name }) : t('shelves.playlist_already', { name }), missing)
}

export async function importPlaylistFile(file: File): Promise<void> {
  if (file.size > MAX_BYTES) return say(getT()('shelves.playlist_invalid', { file: file.name }))
  importPlaylistText(decodePlaylist(new Uint8Array(await file.arrayBuffer())), file.name)
}

/** Save these songs as an M3U file, and say what it is called. */
export async function savePlaylist(name: string, songs: readonly Track[]): Promise<string> {
  const { roots } = useLibraryStore.getState()
  const file = playlistFileName(name)
  const folder = (track: Track) => {
    const root = rootOf(roots, track.path)
    return root ? prefixOf(root) : ''
  }
  await saveTextFile(file, buildM3u(name, songs, folder, (s) => !isMusicLibraryTrack(roots, s)), 'audio/x-mpegurl')
  return file
}
